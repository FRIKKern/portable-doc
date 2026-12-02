// SPDX-License-Identifier: Apache-2.0
// `portable-doc anchors`: each doc's heading anchors and block ids, and with --unused the ones no doc in the
// folder links to. A link is resolved as links --check resolves it: #name in its doc, a relative address from
// its doc's folder, a [[wikilink]] by wikilinks.js; a toc block links to the headings it shows.

import fs from 'node:fs';
import path from 'node:path';
import { anchors as anchorNames } from '../anchors.js';
import { eachBlock, isHeading } from '../block-walk.js';
import { docsAndNotes, isFolder } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs } from '../shared.js';
import { allLinks, wikiPages, wikiTarget } from '../wikilinks.js';
import { shown } from '../words.js';
import { folderPages, fragment, isRelative, resolved } from './links.js';
import { outline } from './outline.js';
import { MAX_DOCS, MAX_DOC_BYTES } from './rename.js';

export const order = 8.51;
export const synopsis = '<file-or-folder>...';
export const summary = 'list heading anchors and block ids, or those no doc links to';
export const usage = `Usage: portable-doc anchors <file-or-folder>... [--unused [--ignore-toc]] [--min-level N] [--json]

Each doc's heading anchors (as render --heading-ids writes them) and block ids, in document order, one line
each: h<level> #anchor and the heading's words, or id #name and the block's type.
A folder stands for every .json doc and .md or .markdown note under it. At most ${MAX_DOCS} docs, each at most 32 MiB.
  --unused        only those no doc given links to, grouped by doc, top-level headings first, then block ids:
                  a #name link in the same doc, a relative address (./guide.json#install) from the doc's
                  folder, a [[Doc#Heading]] wikilink, as links --check resolves each; and a toc block,
                  which links to each heading of its doc within its depth
  --ignore-toc    with --unused, a toc block links to nothing
  --min-level N   leave out headings above level N (2 leaves out h1s); block ids stay
  --json          print [{ file, anchors: [{ anchor, text, level }] }], level null for a block id;
                  with --unused [{ file, unused: [...] }], only the docs with one
Exit: 0 listed, 2 usage error, more docs than the limit, a doc over 32 MiB, unreadable file, bad JSON or not a doc.`;

export const flags = { '--unused': 'unused', '--ignore-toc': 'ignoreToc', '--min-level': 'minLevel=', '--json': 'json' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const key = (file, name) => `${path.resolve(file)}\0${name}`;

/** A doc's anchors in document order: [{ anchor, text, level }], a block id's text its type and level null. */
export function anchorRows(doc) {
  const blocks = blocksOf(doc);
  const headings = outline(blocks);
  const names = anchorNames(headings);
  const rows = headings.map((h, i) => ({ anchor: names[i], text: h.text, level: h.level, at: h.path }));
  const seen = new Set(names);
  eachBlock(blocks, (b, at) => {
    if (isHeading(b) || typeof b.id !== 'string' || b.id.trim() === '' || seen.has(b.id)) return;
    seen.add(b.id);
    rows.push({ anchor: b.id, text: String(b.type ?? ''), level: null, at });
  });
  const order = new Map();
  eachBlock(blocks, (_, at) => order.set(at, order.size));
  return rows.sort((a, b) => order.get(a.at) - order.get(b.at)).map(({ at, ...row }) => row);
}

/** The anchors the links in `docs` ([{ file, doc }]) reach, as key(file, anchor): toc blocks too unless `ignoreToc`. */
export function linkedAnchors(docs, { ignoreToc = false } = {}) {
  const pages = wikiPages(docs);
  const [used, folders] = [new Set(), new Map()];
  for (const { file, doc } of docs) {
    const blocks = blocksOf(doc);
    for (const l of allLinks(blocks)) {
      if (l.kind === 'wikilink') {
        const t = wikiTarget(file, l.target, pages, () => folderPages(file, folders));
        if (t.anchor !== undefined) used.add(key(t.hit.file, t.anchor));
      } else if (l.href.startsWith('#') || isRelative(l.href)) {
        const name = fragment(l.href);
        if (name !== '') used.add(key(l.href.startsWith('#') ? file : resolved(file, l.href), name));
      }
    }
    if (ignoreToc) continue;
    const headings = outline(blocks);
    const names = anchorNames(headings);
    let top = Infinity;
    for (const h of headings) top = Math.min(top, h.level);
    eachBlock(blocks, (b) => {
      if (b.type !== 'toc') return;
      const depth = Number.isInteger(b.depth) ? b.depth : 6;
      headings.forEach((h, i) => h.level < top + depth && used.add(key(file, names[i])));
    });
  }
  return used;
}

const rowLine = (r) => `  ${r.level === null ? 'id' : `h${r.level}`} #${shown(r.anchor)}  ${r.text === '' ? '(no text)' : shown(r.text)}\n`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!files.length) throw new UsageError('give a folder or files');
  if (files.includes('-')) throw new UsageError('anchors reads files and folders, not stdin: links between docs need their names');
  if (opts.ignoreToc && !opts.unused) throw new UsageError('--ignore-toc works only with --unused');
  const minLevel = opts.minLevel === undefined ? 1 : Number(opts.minLevel);
  if (!Number.isInteger(minLevel) || minLevel < 1 || minLevel > 6) throw new UsageError(`--min-level ${shown(opts.minLevel)} is not a level from 1 to 6`);
  const inputs = [...new Set(files.flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f])))];
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_DOC_BYTES) throw new UsageError(`${shown(file)} is over 32 MiB; give a folder without it`);
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push({ file, doc: input.doc });
  }
  const used = opts.unused ? linkedAnchors(docs, { ignoreToc: opts.ignoreToc }) : null;
  const rank = (r) => (r.level === null ? 7 : r.level);
  const out = docs.map(({ file, doc }) => {
    let rows = anchorRows(doc).filter((r) => r.level === null || r.level >= minLevel);
    if (used) rows = rows.filter((r) => !used.has(key(file, r.anchor))).sort((a, b) => rank(a) - rank(b));
    return { file: shown(file), rows };
  });
  if (used) {
    const unused = out.filter((d) => d.rows.length);
    if (opts.json) io.stdout(jsonText(unused.map((d) => ({ file: d.file, unused: d.rows }))));
    else io.stdout(unused.length ? unused.map((d) => `${d.file}:\n${d.rows.map(rowLine).join('')}`).join('') : failed ? '' : 'every anchor is linked\n');
  } else if (opts.json) io.stdout(jsonText(out.map((d) => ({ file: d.file, anchors: d.rows }))));
  else io.stdout(out.map((d) => (d.rows.length ? `${d.file}:\n${d.rows.map(rowLine).join('')}` : `${d.file}: no anchors\n`)).join(''));
  return failed ? 2 : 0;
}

export const readme = `## Anchors

\`\`\`console
$ npx portable-doc anchors --unused docs
docs/guide.json:
  h2 #berths  Berths
  id #piers  section
\`\`\`

Every heading anchor (as \`render --heading-ids\` writes it) and block id in each
doc, one line each in document order: \`h<level> #anchor\` and the heading's words,
or \`id #name\` and the block's type. A folder stands for every doc and note under it.
\`--unused\` keeps only those no doc given links to, so a team sees the sections
reached only by scrolling: grouped by doc, top-level headings first, then block ids.
A link counts as \`links --check\` resolves it: a \`#name\` in the same doc,
\`./guide.json#install\` from the doc's folder, or a \`[[Guide#Install]]\` wikilink;
a toc block links to each heading it shows (within its \`depth\`), unless
\`--ignore-toc\`. \`--min-level 2\` leaves out h1s. \`--json\` prints \`[{ file,
anchors: [{ anchor, text, level }] }]\`, \`level\` \`null\` for a block id, or with
\`--unused\` \`[{ file, unused: [...] }]\` for the docs that have one. It reads at
most 10,000 docs, each at most 32 MiB; an unreadable file or bad JSON exits 2.`;
