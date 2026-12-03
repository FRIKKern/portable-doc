// SPDX-License-Identifier: Apache-2.0
// `portable-doc cite`: the [@key] citations across docs against the references doc: each cited key with
// its count and the docs citing it, the keys no reference has (with the closest one) and the references nobody cites.

import fs from 'node:fs';
import path from 'node:path';
import { blockIds, citations } from '../citations.js';
import { closest } from '../closest.js';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs, sameFile } from '../shared.js';
import { shown } from '../words.js';
import { MAX_DOCS, MAX_DOC_BYTES } from './rename.js';

// A key longer than this gets no closest key: edit distance grows with the square of the length.
const MAX_KEY = 200;

export const order = 7.652;
export const synopsis = '<file or folder...>';
export const summary = 'list the citations across docs: each key with the docs citing it, keys with no reference and references nobody cites';
export const usage = `Usage: portable-doc cite <file or folder...> [--references <file>] [--json] [--check]

Reads every [@key] citation in the docs, as the Pandoc and Quarto imports keep them (inline code
such as [@knuth1984, p. 4]), and the references doc: a block per entry, its id the citation key, as
import refs.bib writes it. Lists each cited key with its count and the docs citing it, most cited
first; then missing, each key cited that no reference has, with the closest key within 2 edits;
then unused, each reference no doc cites and no missing key is closest to. The references doc
itself is not read for citations.
Without a references doc, every cited key is listed and missing and unused are not checked.
A folder stands for every .json doc under it. At most ${MAX_DOCS} docs, each at most 32 MiB.
  --references <file>  the references doc (default: portable-doc.json's references)
  --json   print { references, cited, missing, unused }: cited and missing each a list of
           { key, count, docs }, missing with closest (null for none), unused a list of keys
  --check  exit 1 when a citation is missing (needs a references doc)
Exit: 0 listed, 1 a citation is missing under --check, 2 usage error, unreadable file, bad JSON or not a doc.`;

export const flags = { '--references': 'references=', '--json': 'json', '--check': 'check' };

/**
 * The citations of `docs` ([{ file, doc }]) against `ids` (the references doc's block ids, null for none):
 * { cited, missing, unused }. cited and missing are [{ key, count, docs }], most cited first, missing with
 * its closest key (or null); unused is the keys of `ids` no doc cites and no missing key is closest to,
 * in the references doc's order.
 */
export function citeReport(docs, ids) {
  const keys = new Map(); // key → { key, count, docs }
  for (const { file, doc } of docs) {
    for (const { key } of citations(doc)) {
      const row = keys.get(key) ?? { key, count: 0, docs: [] };
      keys.set(key, row);
      row.count++;
      if (row.docs[row.docs.length - 1] !== file) row.docs.push(file);
    }
  }
  const rows = [...keys.values()].sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  if (!ids) return { cited: rows, missing: [], unused: [] };
  const names = [...ids];
  const size = (s) => Array.from(s).length;
  const near = (key) => {
    if (size(key) > MAX_KEY) return null;
    // Two strings more than 2 code points apart in length are more than 2 edits apart.
    return closest(key, names.filter((n) => Math.abs(size(n) - size(key)) <= 2)) ?? null;
  };
  const missing = rows.filter((r) => !ids.has(r.key)).map((r) => ({ ...r, closest: near(r.key) }));
  // A reference that is a missing key's closest is the one meant, not one that could go.
  const meant = new Set(missing.map((r) => r.closest));
  return { cited: rows.filter((r) => ids.has(r.key)), missing, unused: names.filter((id) => !keys.has(id) && !meant.has(id)) };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!files.length) throw new UsageError('give a file or folder to read');
  if (files.includes('-')) throw new UsageError('cite reads files and folders, not stdin');
  const refs = opts.references ?? readConfig()?.references ?? null;
  if (opts.check && !refs) throw new UsageError('--check needs a references doc: give --references <file> or set references in portable-doc.json');
  let ids = null;
  if (refs) {
    const input = await loadDoc(refs, io);
    if (input.failure) throw new UsageError(`references ${input.name}: ${input.failure.message}`);
    ids = blockIds(input.doc);
  }
  const inputs = files.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f])).filter((f) => !refs || !sameFile(f, refs));
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_DOC_BYTES) throw new UsageError(`${shown(file)} is over 32 MiB; give a folder without it`);
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    docs.push({ file: input.name, doc: input.doc });
  }
  const report = citeReport(docs, ids);
  if (opts.json) io.stdout(jsonText({ references: refs === null ? null : shown(path.relative('.', refs) || refs), ...report }));
  else {
    const row = (r) => `  ${shown(r.key)}  ${r.count}  ${r.docs.join(', ')}${r.closest ? `  closest ${shown(r.closest)}` : ''}\n`;
    const list = (name, rows, line) => `${name}:\n${rows.length ? rows.map(line).join('') : '  none\n'}`;
    io.stdout(list('cited', report.cited, row));
    if (ids) io.stdout(list('missing', report.missing, row) + list('unused', report.unused, (key) => `  ${shown(key)}\n`));
  }
  if (!ids) io.stderr('no references doc (give --references <file> or set references in portable-doc.json): missing and unused not checked\n');
  if (failed) return 2;
  return opts.check && report.missing.length ? 1 : 0;
}

export const readme = `## Cite

\`\`\`console
$ npx portable-doc cite papers --references refs.json
cited:
  knuth1984  2  papers/intro.json, papers/method.json
missing:
  lamprt1994  1  papers/method.json  closest lamport1994
unused:
  unused2001
\`\`\`

A research folder with a references doc needs to know which references are
used, which citations point at nothing and which entries could go. \`cite\` reads
every \`[@key]\` citation in the docs, as the Pandoc and Quarto imports keep them
(inline code such as \`[@knuth1984, p. 4]\`), and the references doc
\`portable-doc.json\`'s \`references\` names (or \`--references\`): a block per
entry, its id the citation key, as \`import refs.bib\` writes it. It lists each
cited key with its count and the docs citing it, most cited first; then missing,
each key cited that no reference has, with the closest key within 2 edits; then
unused, each reference no doc cites (one that is a missing key's closest is taken
as meant, so not listed). Without a references doc it lists the cited
keys only. A folder stands for every \`.json\` doc under it; at most 10,000 docs
are read, each at most 32 MiB.

\`--check\` exits 1 when a citation is missing, for CI. \`--json\` prints
\`{ references, cited, missing, unused }\`. Exit 0 when listed, 2 for an
unreadable file, bad JSON or a file that is not a doc.`;
