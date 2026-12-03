// SPDX-License-Identifier: Apache-2.0
// `portable-doc graph <folder>`: which docs link to which, each doc's backlinks, and the docs no
// doc links to. Relative links are resolved as links --check does, [[wikilinks]] as wikilinks.js does.

import fs from 'node:fs';
import path from 'node:path';
import { docsAndNotes } from '../check.js';
import { GLOB_FLAGS, GLOB_USAGE, walkFolders } from '../walk-globs.js';
import { clusterList } from '../graph-clusters.js';
import { MAX_DOCS, graphPage } from '../graph-html.js';
import { label, mapDoc, mermaid } from '../graph-map.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, closest, jsonText, number, parseArgs, sameFile, writeWords } from '../shared.js';
import { allLinks, wikiPages } from '../wikilinks.js';
import { shown } from '../words.js';
import { isRelative, target } from './links.js';

export const order = 8.52;
export const synopsis = '<folder or file...>';
export const summary = 'map which docs link to which, with backlinks and orphans';
export const usage = `Usage: portable-doc graph <folder|file...> [--to <doc> | --orphans [--root-doc <doc>] | --from <doc> [--max-depth <n>] [--check] | --clusters [--root-doc <doc>] [--check]] [--dot | --mermaid | --doc [-o <file>] | --html <file> | --json]

Reads every doc once and collects an edge for each link from one doc to another among them: a relative
address (./guide.json, ../a.json#install; the #name is ignored) and a [[wikilink]] naming a doc by its title
or file name without .json, case ignored. A link from a doc to itself is no edge. Lists each doc with its
outgoing and incoming counts. A folder stands for every .json doc and .md or .markdown note under it.
A note is read as import reads it, so block paths in the output are its imported doc's.
  --to <doc>        the backlinks of one doc: each linking doc, the block path and the link's words
  --orphans         the docs no other doc links to; exit 1 when there are any
  --root-doc <doc>  with --orphans or --html, a doc (an index or README) that is no orphan without links to it;
                    with --clusters, the doc whose cluster is main (default: the top index or README)
  --from <doc>      the clicks from one start page: breadth-first over the edges, each doc it reaches with
                    its depth and shortest path as a chain of titles, then the docs no path reaches
  --max-depth <n>   with --from, mark each doc more than n clicks from the start as beyond
  --clusters        the islands: groups of docs that link only among themselves (links taken both ways),
                    largest first with their docs, the root doc's marked main; for each other one a bridge,
                    the doc in main whose title shares the most words with one of its docs (else the root)
  --check           with --from, exit 1 when a doc is beyond --max-depth or unreachable; with --clusters,
                    exit 1 when there is more than one cluster
  --dot             write the graph as Graphviz dot
  --mermaid         write the graph as a Mermaid flowchart: a node per doc named by its title (else file
                    name), an edge per linking pair (|n| when n links make it), orphans dashed; over 200
                    docs, a subgraph per folder
  --doc             write a map doc: a heading, a diagram block of that flowchart, a table of each doc
                    with its counts and a relative link to it, and the orphans; ids on every block
  --html <file>     write one offline page drawing the graph: a box per doc in a column per folder, in
                    the order read, a line per linking pair (thicker for more links), orphans outlined
                    dashed, the root doc starred (--root-doc, else the top index or README); hover a box
                    to light its links, click it to list them with their words. Same folder, same
                    bytes. With --to it lights that doc's backlinks, with --orphans it dims linked docs.
                    Over ${MAX_DOCS} docs it writes the list instead and says to use --dot
  -o, --output <file>  with --doc, write the map to this file (links relative to it), not stdout
  --json            print { nodes: [{ file, out, in }], edges: [{ from, to, href, path, text }] }
                    (with --to the backlinks, with --orphans the orphan files, with --from
                    { from, maxDepth, rows: [{ file, depth, path }], beyond, unreachable }, path the files;
                    with --clusters { root, clusters: [{ main, files, bridge: { from, to, words } | null }] })
${GLOB_USAGE}
Exit: 0 listed, 1 --orphans found one or --check a doc too deep, unreachable or in a second cluster, 2 usage error, a file that
is not a doc, a --to or --from doc not in the graph, or over the --html limit.`;

export const flags = { '--to': 'to=', '--orphans': 'orphans', '--root-doc': 'rootDoc=', '--dot': 'dot', '--mermaid': 'mermaid', '--doc': 'doc', '--output': 'output=', '-o': 'output=', '--html': 'html=', '--json': 'json', '--from': 'from=', '--max-depth': 'maxDepth=', '--check': 'check', '--clusters': 'clusters', ...GLOB_FLAGS };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** The edges among `docs` ([{ file, doc }], file as given): { from, to, href, path, text }, in doc and block order. */
export function edges(docs) {
  const byPath = new Map(docs.map((d) => [path.resolve(d.file), d.file]));
  const pages = wikiPages(docs);
  const out = [];
  for (const { file, doc } of docs) {
    for (const l of allLinks(blocksOf(doc))) {
      const to = linkTarget(l, file, byPath, pages);
      if (to !== undefined && to !== file) out.push({ from: file, to, href: l.href, path: l.path, text: l.text });
    }
  }
  return out;
}

/** The doc file a link `l` (allLinks) in `file` names among the docs (`byPath`: resolved path to file, `pages`: wikiPages), else undefined. */
export function linkTarget(l, file, byPath, pages) {
  if (l.kind === 'wikilink') {
    const cut = l.target.indexOf('#');
    const key = (cut < 0 ? l.target : l.target.slice(0, cut)).trim().toLowerCase();
    return key === '' ? undefined : pages.find((p) => p.keys.has(key))?.file;
  }
  return isRelative(l.href) && target(l.href) !== '' ? byPath.get(path.resolve(path.dirname(file), target(l.href))) : undefined;
}

// The doc a --to or --root-doc names: its path, else the one doc whose path ends in it.
function named(files, wanted, flag) {
  const exact = files.find((f) => path.resolve(f) === path.resolve(wanted));
  if (exact !== undefined) return exact;
  const tail = files.filter((f) => f.split(path.sep).join('/').endsWith(`/${wanted.split(path.sep).join('/')}`));
  if (tail.length === 1) return tail[0];
  const near = closest(path.basename(wanted), files.map((f) => path.basename(f)));
  throw new UsageError(`${flag} ${shown(wanted)} is ${tail.length ? 'more than one doc in the graph; give its path' : `not a doc in the graph${near === undefined ? '' : `; did you mean ${shown(near)}?`}`}`);
}

/** Breadth-first from `start` over the edges `list`: [{ file, depth, path }] in the order reached, path the files from start to file. */
export function reach(start, list) {
  const next = new Map();
  for (const e of list) {
    if (!next.has(e.from)) next.set(e.from, []);
    next.get(e.from).push(e.to);
  }
  const rows = [{ file: start, depth: 0, path: [start] }];
  const seen = new Set([start]);
  for (const row of rows) {
    for (const to of next.get(row.file) ?? []) {
      if (seen.has(to)) continue;
      seen.add(to);
      rows.push({ file: to, depth: row.depth + 1, path: [...row.path, to] });
    }
  }
  return rows;
}

const dotId = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;

export function dot(files, list) {
  const pairs = [...new Set(list.map((e) => `${dotId(e.from)} -> ${dotId(e.to)};`))];
  return `digraph docs {\n${files.map((f) => `  ${dotId(f)};\n`).join('')}${pairs.map((p) => `  ${p}\n`).join('')}}\n`;
}

export async function run(args, io) {
  const { files: given, opts } = parseArgs(flags, args);
  if (!given.length) throw new UsageError('give a folder or files');
  if (given.includes('-')) throw new UsageError('graph reads files, not stdin: links between docs need their names');
  const forms = ['dot', 'mermaid', 'doc', 'html', 'json'].filter((k) => opts[k] !== undefined && opts[k] !== false).map((k) => `--${k}`);
  if (forms.length > 1) throw new UsageError(`${forms[0]} and ${forms[1]} cannot be used together`);
  if (opts.to !== undefined && opts.orphans) throw new UsageError('--to and --orphans cannot be used together');
  const drawn = forms.find((f) => f !== '--json' && f !== '--html');
  if (drawn && (opts.to !== undefined || opts.orphans)) throw new UsageError(`${drawn} cannot be used with ${opts.orphans ? '--orphans' : '--to'}`);
  if (opts.output !== undefined && !opts.doc) throw new UsageError('-o works only with --doc');
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (opts.rootDoc !== undefined && !opts.orphans && !opts.clusters && opts.html === undefined) throw new UsageError('--root-doc works only with --orphans, --clusters or --html');
  if (opts.from === undefined && opts.maxDepth !== undefined) throw new UsageError('--max-depth works only with --from');
  if (opts.from === undefined && !opts.clusters && opts.check) throw new UsageError('--check works only with --from or --clusters');
  const other = opts.to !== undefined ? '--to' : opts.orphans ? '--orphans' : forms.find((f) => f !== '--json');
  if (opts.from !== undefined && other) throw new UsageError(`--from cannot be used with ${other}`);
  const besides = opts.from !== undefined ? '--from' : other;
  if (opts.clusters && besides) throw new UsageError(`--clusters cannot be used with ${besides}`);
  const maxDepth = number('--max-depth', opts.maxDepth);
  const inputs = [...new Set(walkFolders(given, opts, io, (f) => docsAndNotes(f)))];
  if (output !== null && inputs.some((f) => sameFile(f, output))) throw new UsageError('-o would overwrite an input file');
  if (opts.html !== undefined && opts.html !== '-' && inputs.some((f) => sameFile(f, opts.html))) throw new UsageError('--html would overwrite an input file');
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push({ file, doc: input.doc });
  }
  const files = docs.map((d) => d.file);
  const list = edges(docs);
  if (opts.from !== undefined) return reachList(docs, list, named(files, opts.from, '--from'), maxDepth, opts, io, failed);
  if (opts.clusters) return clusterList(docs, list, rootOf(files, opts), opts, io, failed);
  if (opts.html !== undefined) return htmlPage(docs, list, opts, io, failed);
  if (opts.to !== undefined) {
    const to = named(files, opts.to, '--to');
    const back = list.filter((e) => e.to === to).map(({ from, href, path: at, text }) => ({ from, href, path: at, text }));
    if (opts.json) io.stdout(jsonText(back));
    else io.stdout(back.length ? back.map((b) => `${shown(b.from)}  ${shown(b.path)}  ${b.text === '' ? '(no text)' : shown(b.text)}\n`).join('') : `${shown(to)}: no backlinks\n`);
    return failed ? 2 : 0;
  }
  if (opts.orphans) {
    const root = opts.rootDoc === undefined ? undefined : named(files, opts.rootDoc, '--root-doc');
    const linked = new Set(list.map((e) => e.to));
    const orphans = files.filter((f) => f !== root && !linked.has(f));
    if (opts.json) io.stdout(jsonText(orphans));
    else io.stdout(orphans.length ? orphans.map((f) => `${shown(f)}\n`).join('') : 'no orphans\n');
    return failed ? 2 : orphans.length ? 1 : 0;
  }
  if (opts.dot || opts.mermaid) {
    io.stdout(opts.dot ? dot(files, list) : mermaid(docs, list));
    return failed ? 2 : 0;
  }
  if (opts.doc) {
    const map = jsonText(mapDoc(docs, list, path.resolve(output === null ? '.' : path.dirname(output))));
    if (output === null) io.stdout(map);
    else {
      try {
        fs.writeFileSync(output, map);
      } catch (error) {
        return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
      }
    }
    return failed ? 2 : 0;
  }
  const nodes = files.map((file) => ({ file, out: list.filter((e) => e.from === file).length, in: list.filter((e) => e.to === file).length }));
  if (opts.json) io.stdout(jsonText({ nodes, edges: list }));
  else io.stdout(nodes.map((n) => `${shown(n.file)}  ${n.out} out  ${n.in} in\n`).join(''));
  return failed ? 2 : 0;
}

// graph --from: each doc the start reaches with its depth and path, those past --max-depth, those it never reaches.
function reachList(docs, list, start, maxDepth, opts, io, failed) {
  const rows = reach(start, list);
  const far = (r) => maxDepth !== undefined && r.depth > maxDepth;
  const beyond = rows.filter(far).map((r) => r.file);
  const reached = new Set(rows.map((r) => r.file));
  const unreachable = docs.map((d) => d.file).filter((f) => !reached.has(f));
  if (opts.json) io.stdout(jsonText({ from: start, maxDepth: maxDepth ?? null, rows, beyond, unreachable }));
  else {
    const titles = new Map(docs.map((d) => [d.file, label(d)]));
    const chain = (r) => r.path.map((f) => shown(titles.get(f))).join(' → ');
    const lines = rows.map((r) => `${shown(r.file)}  ${r.depth}  ${chain(r)}${far(r) ? `  (beyond ${maxDepth})` : ''}\n`);
    const lost = unreachable.map((f) => `${shown(f)}  unreachable\n`);
    const deep = maxDepth === undefined ? '' : `${beyond.length} beyond ${maxDepth} clicks, `;
    io.stdout(`${[...lines, ...lost].join('')}${deep}${unreachable.length} unreachable from ${shown(start)}\n`);
  }
  return failed ? 2 : opts.check && beyond.length + unreachable.length ? 1 : 0;
}

// The root doc: --root-doc, else the index or README nearest the top, else undefined.
function rootOf(files, opts) {
  if (opts.rootDoc !== undefined) return named(files, opts.rootDoc, '--root-doc');
  const parts = (f) => path.resolve(f).split(path.sep).length;
  return files.filter((f) => /^(index|readme)\.(json|md|markdown)$/i.test(path.basename(f))).sort((a, b) => parts(a) - parts(b))[0];
}

// graph --html: the page, lighting --to's backlinks or dimming all but --orphans; the exit as theirs.
function htmlPage(docs, list, opts, io, failed) {
  const files = docs.map((d) => d.file);
  const to = opts.to === undefined ? undefined : named(files, opts.to, '--to');
  const root = rootOf(files, opts);
  const orphans = opts.orphans ? files.filter((f) => f !== root && !list.some((e) => e.to === f)).length : 0;
  const code = failed ? 2 : orphans ? 1 : 0;
  if (files.length > MAX_DOCS) {
    io.stdout(files.map((file) => `${shown(file)}  ${list.filter((e) => e.from === file).length} out  ${list.filter((e) => e.to === file).length} in\n`).join(''));
    io.stderr(`graph --html draws at most ${MAX_DOCS} docs and these are ${files.length}; listed them instead: use --dot for a graph this big\n`);
    return 2;
  }
  const html = graphPage(docs, list, { root, to, orphans: opts.orphans === true });
  if (opts.html === '-') return io.stdout(html), code;
  try {
    fs.writeFileSync(opts.html, html);
  } catch (error) {
    return io.stderr(`${shown(opts.html)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return code;
}

export const readme = `## Graph

\`\`\`console
$ npx portable-doc graph docs/
docs/guide.json  1 out  1 in
docs/index.json  2 out  0 in
docs/tides.json  0 out  2 in
$ npx portable-doc graph docs/ --to tides.json
docs/guide.json  /blocks/3  the tide tables
docs/index.json  /blocks/1  Tides
$ npx portable-doc graph docs/ --orphans --root-doc index.json
no orphans
\`\`\`

\`graph\` shows how a folder of docs hangs together. It reads every doc once and
collects an edge for each link from one doc to another among them: a relative
address (\`./guide.json\`, \`../tides.json#install\`, the \`#name\` ignored) and a
\`[[wikilink]]\` naming a doc by its title or file name without \`.json\`, case
ignored, as \`links --check\` resolves them. A link from a doc to itself is no
edge. It lists each doc with its outgoing and incoming counts. \`--to tides.json\`
lists that doc's backlinks: the linking doc, the block path and the link's words.
\`--orphans\` lists the docs no other doc links to and exits 1 when there are any;
\`--root-doc index.json\` exempts the index or README every reader starts from.
\`--from index.json --max-depth 3\` walks the links breadth-first from that start
page and lists each doc it reaches with its click depth and shortest path as a
chain of titles (\`Home → Guide → Tides\`), marks the docs more than three clicks
deep as beyond, and lists the docs no path reaches at all; \`--check\` exits 1
when there is one of either, so CI can hold a folder to "everything within three
clicks of the index".
\`--clusters\` finds the islands orphans miss: groups of docs that link to each
other and never to the rest (links taken both ways, wikilinks resolved as above).
It lists each group largest first with its docs, marks the one holding the root
doc (\`--root-doc\`, else the top index or README) as main, and for every other
group names a bridge: the doc in main whose title shares the most words with one
of the group's docs, the place a link would join them. \`--check\` exits 1 when
there is more than one group.
\`--dot\` writes Graphviz (\`graph docs/ --dot | dot -Tsvg > docs.svg\`) and
\`--json\` prints \`{ nodes, edges }\`. \`--mermaid\` writes a Mermaid flowchart that
GitHub and every PortableDoc renderer draw: a node per doc named by its title,
an edge per linking pair (\`|2|\` when two links make it) and the orphans dashed;
over 200 docs it groups each folder in a subgraph. \`--doc -o docs/map.json\`
writes a map doc: that flowchart in a diagram block, a table of each doc with
its counts and a link to it, and a list of the orphans, so \`render\` and
\`preview\` show the folder as one page. Exit 2 for a file that is not a doc or a \`--to\`
doc not in the graph. \`--html docs/graph.html\` writes one offline page that draws
the folder: a box per doc in a column per folder, a line per linking pair, the
orphans outlined dashed and the root doc starred; hover a doc to light its links,
click it to list them with their words. The layout is a fixed grid, so the same
folder gives the same page; it needs no Graphviz.`;
